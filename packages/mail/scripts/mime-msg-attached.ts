/*
 * Writes every message that is attached to a .msg file out as a .msg file of its own, the way
 * the reader hands it over, so that an independent reader can be asked whether those files are
 * sound:
 *
 *   npx tsx packages/mail/scripts/mime-msg-attached.ts packages/mail/corpus/msg packages/mail/corpus/msg-attached
 *   .venv/bin/python -I packages/mail/scripts/mime-msg-oracle.py packages/mail/corpus/msg-attached
 *
 * The file for attachment 2 of poi/a.msg is written to <output>/poi/a.msg/2.msg. tests/msg then
 * checks that the oracle reads the same message from it as from inside the file it came out of.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { openMsgFiles } from '../src/msg';

const [input, output] = process.argv.slice(2);
if (input === undefined || output === undefined) {
  console.error('usage: mime-msg-attached.ts <folder of .msg files> <output folder>');
  process.exit(1);
}

const files = readdirSync(input, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.msg'));
let written = 0;
for (const path of files.sort()) {
  const mailbox = await openMsgFiles([{ name: path, blob: new Blob([readFileSync(join(input, path))]) }]);
  const message = await mailbox.message('0').catch(() => null);
  for (const attachment of message?.attachments ?? []) {
    if (attachment.contentType !== 'application/vnd.ms-outlook') continue;
    const target = join(output, path, `${attachment.id}.msg`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, new Uint8Array(await (await mailbox.attachment('0', attachment.id)).arrayBuffer()));
    written++;
  }
}
console.log(`${written} attached messages written under ${relative(process.cwd(), output)}`);
