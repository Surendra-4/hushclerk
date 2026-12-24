import { parseMime } from './parse';
import type { ParsedSummary } from './parsed-mail';

/** A header block longer than this is not one: the message has no empty line, and a list row does not need the rest. */
const HEADER_READ_LIMIT = 1024 * 1024;

/**
 * What a list row shows of a message, read from its header block alone. The attachment count
 * cannot come from there; the caller has it from outlining the message.
 *
 * Null when the headers are ones no parser will take (see parseMime), so that the caller can
 * still give the message a row and the rest of the folder lists.
 */
export async function headerSummary(
  message: Blob,
  headerLength: number,
  attachmentCount: number,
): Promise<ParsedSummary | null> {
  const headers = await message.slice(0, Math.min(headerLength, HEADER_READ_LIMIT)).arrayBuffer();
  try {
    const { subject, from, to, date } = await parseMime(headers);
    return { subject, from, to, date, attachmentCount };
  } catch {
    return null;
  }
}
