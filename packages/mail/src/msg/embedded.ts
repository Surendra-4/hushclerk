import { childOf } from './cfb';
import type { CfbEntry, CompoundFile } from './cfb';
import { writeCompoundFile } from './cfb-writer';
import type { CfbNode } from './cfb-writer';
import { HEADER_OF_EMBEDDED_MESSAGE, HEADER_OF_MESSAGE } from './properties';

const PROPERTIES_STREAM = '__properties_version1.0';
const NAMED_PROPERTIES = '__nameid_version1.0';

/** CLSID_MailMessage, {00020D0B-0000-0000-C000-000000000046}: what marks a compound file as a .msg. */
const MESSAGE_CLASS_ID = Uint8Array.of(0x0b, 0x0d, 0x02, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46);

/**
 * A message that is attached to another, as a .msg file of its own: what Outlook writes when
 * the attachment is dragged to the desktop. Two things differ between an attached message and
 * a file's own ([MS-OXMSG] 2.4.1): the header of its property stream is eight bytes shorter,
 * and the table that gives named properties their ids is kept once, by the outermost message.
 */
export function embeddedMessageFile(file: CompoundFile, embedded: CfbEntry): Uint8Array<ArrayBuffer> {
  const copy = (entry: CfbEntry): CfbNode =>
    entry.children === null
      ? { name: entry.name, data: file.read(entry) }
      : { name: entry.name, children: [...entry.children.values()].map(copy) };

  const nodes = [...(embedded.children?.values() ?? [])].map((entry): CfbNode => {
    if (entry.children !== null || entry.name.toLowerCase() !== PROPERTIES_STREAM) return copy(entry);
    const properties = file.read(entry);
    const widened = new Uint8Array(properties.length + HEADER_OF_MESSAGE - HEADER_OF_EMBEDDED_MESSAGE);
    widened.set(properties.subarray(0, HEADER_OF_EMBEDDED_MESSAGE));
    widened.set(properties.subarray(HEADER_OF_EMBEDDED_MESSAGE), HEADER_OF_MESSAGE);
    return { name: entry.name, data: widened };
  });

  const names = childOf(file.root, NAMED_PROPERTIES);
  if (names !== null) nodes.push(copy(names));
  return writeCompoundFile(nodes, MESSAGE_CLASS_ID);
}
