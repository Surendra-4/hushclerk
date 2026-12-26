/**
 * Writes a message as an Outlook .msg file ([MS-OXMSG]): a compound file whose root holds the message's
 * properties, with a storage for each recipient and each attachment.
 */
import { writeCompoundFile } from '../../../packages/mail/src/msg/cfb-writer';
import type { CfbNode } from '../../../packages/mail/src/msg/cfb-writer';
import type { Person, SampleMessage } from '../../e2e/fixtures/mail/sample-mail';

/** CLSID_MailMessage, which marks a compound file as a .msg. */
const MESSAGE = Uint8Array.of(0x0b, 0x0d, 0x02, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46);

const READABLE_WRITABLE = 0x06;
/** From 1 January 1601, where Windows starts counting, to 1970, in milliseconds. */
const WINDOWS_EPOCH = Date.UTC(1601, 0, 1);

/** One property: a number, a time, a text, or bytes. */
type Property = readonly [tag: number, value: number | Date | string | Uint8Array];

/** The nodes of one storage: the list of its properties, and a stream for each text and each run of bytes. */
function storage(header: Uint8Array, properties: readonly Property[]): CfbNode[] {
  const list = new Uint8Array(header.length + properties.length * 16);
  const view = new DataView(list.buffer);
  const nodes: CfbNode[] = [{ name: '__properties_version1.0', data: list }];
  list.set(header);
  properties.forEach(([tag, value], index) => {
    const at = header.length + index * 16;
    const describe = (type: number): void => {
      view.setUint16(at, type, true);
      view.setUint16(at + 2, tag, true);
      view.setUint32(at + 4, READABLE_WRITABLE, true);
    };
    if (typeof value === 'number') {
      describe(0x0003);
      view.setUint32(at + 8, value, true);
    } else if (value instanceof Date) {
      describe(0x0040);
      view.setBigUint64(at + 8, BigInt(value.getTime() - WINDOWS_EPOCH) * 10_000n, true);
    } else {
      const isText = typeof value === 'string';
      const type = isText ? 0x001f : 0x0102;
      const data = isText ? new Uint8Array(Buffer.from(value, 'utf16le')) : value;
      describe(type);
      // A text counts the two zero bytes that end it, which are not written.
      view.setUint32(at + 8, data.length + (isText ? 2 : 0), true);
      const hex = (number: number): string => number.toString(16).toUpperCase().padStart(4, '0');
      nodes.push({ name: `__substg1.0_${hex(tag)}${hex(type)}`, data });
    }
  });
  return nodes;
}

const numbered = (name: string, index: number): string => `${name}_version1.0_#${index.toString(16).toUpperCase().padStart(8, '0')}`;

export function msgOf(message: SampleMessage): Uint8Array<ArrayBuffer> {
  const { from, to, cc = [], subject, text, html, attachments = [] } = message;
  const sent = new Date(`${message.sent}Z`);
  const recipients = [...to.map((person) => [person, 1] as const), ...cc.map((person) => [person, 2] as const)];
  const names = (people: readonly Person[]): string => people.map(({ name }) => name).join('; ');

  const header = new Uint8Array(32);
  const counts = new DataView(header.buffer);
  counts.setUint32(8, recipients.length, true);
  counts.setUint32(12, attachments.length, true);
  counts.setUint32(16, recipients.length, true);
  counts.setUint32(20, attachments.length, true);

  const properties: Property[] = [
    [0x001a, 'IPM.Note'],
    // Says that the texts are in Unicode.
    [0x340d, 0x00040000],
    // Read, and not a draft.
    [0x0e07, attachments.length > 0 ? 0x11 : 0x01],
    [0x0037, subject],
    [0x0e1d, subject],
    [0x0039, sent],
    [0x0e06, sent],
    [0x0c1a, from.name],
    [0x0c1e, 'SMTP'],
    [0x0c1f, from.address],
    [0x5d01, from.address],
    [0x0042, from.name],
    [0x0064, 'SMTP'],
    [0x0065, from.address],
    [0x0e04, names(to)],
    ...(message.id === undefined ? [] : [[0x1035, `<${message.id}>`] as const]),
    ...(cc.length > 0 ? [[0x0e03, names(cc)] as const] : []),
    ...(text === undefined ? [] : [[0x1000, text] as const]),
    // The HTML is bytes, in the code page the next property names: UTF-8.
    ...(html === undefined ? [] : [[0x1013, new TextEncoder().encode(html)] as const, [0x3fde, 65_001] as const]),
  ];

  return writeCompoundFile(
    [
      ...storage(header, properties),
      ...recipients.map(([{ name, address }, kind], index) => ({
        name: numbered('__recip', index),
        children: storage(new Uint8Array(8), [
          [0x3000, index],
          [0x0c15, kind],
          [0x3001, name],
          [0x3002, 'SMTP'],
          [0x3003, address],
          [0x39fe, address],
        ]),
      })),
      ...attachments.map(({ name, contentType, data }, index) => ({
        name: numbered('__attach', index),
        children: storage(new Uint8Array(8), [
          [0x0e21, index],
          // The file itself, by value.
          [0x3705, 1],
          [0x3701, data],
          [0x3001, name],
          [0x3704, name],
          [0x3707, name],
          [0x370e, contentType],
        ]),
      })),
      // The names of named properties, of which these messages have none. Every .msg has the three lists.
      {
        name: '__nameid_version1.0',
        children: ['00020102', '00030102', '00040102'].map((tag) => ({ name: `__substg1.0_${tag}`, data: new Uint8Array(0) })),
      },
    ],
    MESSAGE,
  );
}
