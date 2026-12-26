/**
 * Makes the sample files that the tool pages offer, all but the Access database.
 *
 *   npm run samples -w site
 *
 * Writes them to public/samples, under the names in each tool's words.ts. The same code writes the
 * same bytes every time. Everything in the files is made up, and they stay inside what each tool does
 * free. A unit test opens every one with its engine and checks what the tool will show of it: run the
 * tests after a change here.
 *
 * Only Jackcess, a Java library, writes Access files. The database is made on Linux, by
 *
 *   packages/access/scripts/with-jackcess.sh site/scripts/samples/SampleDatabase.java "site/public/samples/Sample database.mdb"
 *
 * It starts from the empty database inside the Jackcess jar, which is under the Apache License 2.0:
 * the text of the licence and a notice lie beside it in public/samples and have to stay there. It
 * holds the hour it was made, so its bytes differ from one run to the next.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { looseMessages, outlookArchive, takeoutMbox } from './samples/mail';
import { agreement, presentation, priceList } from './samples/office';
import { employeeList, payrollPdf } from './samples/payroll';
import { schedule } from './samples/schedule';

const folder = new URL('../public/samples/', import.meta.url);

const files: Record<string, Blob | Uint8Array | string> = {
  'Sample agreement.docx': await agreement(),
  'Sample presentation.pptx': await presentation(),
  'Sample price list.xlsx': await priceList(),
  'Sample mailbox.olm': await outlookArchive(),
  'Sample mailbox.mbox': await takeoutMbox(),
  ...(await looseMessages()),
  'Sample schedule.xer': schedule(),
  'Sample payroll.pdf': await payrollPdf(),
  'Sample employee list.xlsx': await employeeList(),
};

await mkdir(folder, { recursive: true });
let total = 0;
for (const [name, content] of Object.entries(files)) {
  const bytes = content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : Buffer.from(content);
  await writeFile(new URL(encodeURIComponent(name), folder), bytes);
  total += bytes.length;
  console.log(`public/samples/${name}  ${(bytes.length / 1024).toFixed(1)} kB`);
}
console.log(`${Object.keys(files).length} files, ${(total / 1024).toFixed(1)} kB`);
