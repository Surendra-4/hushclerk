/**
 * Prints what the engine finds in one file under the harness rules, for looking into a failure.
 *
 *   npx tsx packages/replace/scripts/corpus/show.ts <file> [main|alternate] [output file]
 *
 * With an output file, the matches are applied and the result is written there.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { apply, scan } from '../../src/index';
import { loadRuleSets } from './files';

const [path, which = 'main', output] = process.argv.slice(2);
const set = loadRuleSets()[which === 'alternate' ? 'alternate' : 'main'];
const file = new Blob([readFileSync(path)]);
const report = await scan(file, basename(path), set.rules, set.options);

console.log(`kind ${report.kind}, ${report.matches.length} matches`);
for (const issue of report.issues) console.log(`issue ${issue.code} ${issue.part ?? ''}: ${issue.message}`);
for (const match of report.matches) {
  const mixed = match.mixedFormatting ? ' mixed' : '';
  console.log(
    `${match.id}\trule ${match.rule}\t${match.part}\t${match.where.label}${mixed}\t${match.before}[${match.found}→${match.replacement}]${match.after}`,
  );
}
if (output !== undefined) {
  const applied = await apply(file, basename(path), set.rules, set.options);
  for (const issue of applied.issues) console.log(`apply issue ${issue.code} ${issue.part ?? ''}: ${issue.message}`);
  if (applied.output === null) console.log('nothing to write');
  else writeFileSync(output, new Uint8Array(await applied.output.arrayBuffer()));
}
