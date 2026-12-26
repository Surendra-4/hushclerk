/** One date for everything the samples are packed in, so that the same scripts write the same bytes. */
import { createZip, openZip } from '@odt/zip';
import type { ZipInput } from '@odt/zip';

export const WRITTEN = '2026-11-30T09:00:00Z';

const DEFLATED = 8;

/** The entries of an archive, or of a file that is one, each with that date in place of the hour it was made. */
export async function dated(archive: Blob): Promise<Blob> {
  const zip = await openZip(archive);
  const inputs: ZipInput[] = [];
  for (const entry of zip.entries) {
    inputs.push({ name: entry.name, data: await zip.read(entry), modified: new Date(WRITTEN), compress: entry.method === DEFLATED });
  }
  return createZip(inputs);
}
