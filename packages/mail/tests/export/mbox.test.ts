import { describe, expect, it } from 'vitest';
import { messageToEml, messagesToMbox } from '../../src/export/index';
import type { Mailbox } from '../../src/model';
import { FakeMailbox, person, type FakeMessage } from './support/fake-mailbox';
import { bytesOf, hasPython, leaves, readMbox, textOf, tracked, utf8 } from './support/oracles';

const decoder = new TextDecoder();

function latin1(base64: string): string {
  return Buffer.from(base64, 'base64').toString('latin1');
}

/** Undoes mboxrd quoting: one ">" comes off every line that reads "From " after one or more ">". */
function unquoted(text: string): string {
  return text.replace(/^>(>*From )/gm, '$1');
}

async function mboxOf(
  messages: FakeMessage[],
  format: Mailbox['format'] = 'olm',
): Promise<{ mailbox: FakeMailbox; mbox: Blob; raw: string }> {
  const mailbox = new FakeMailbox([{ name: 'Inbox', messages }], format);
  const mbox = await messagesToMbox(mailbox, mailbox.ids);
  return { mailbox, mbox, raw: decoder.decode(await mbox.arrayBuffer()) };
}

describe.skipIf(!hasPython)('messagesToMbox', () => {
  it("writes messages that Python's mailbox module finds and reads back", async () => {
    const { mailbox, mbox, raw } = await mboxOf([
      { subject: 'First', from: person('Ann', 'ann@example.com'), text: 'one\n', date: new Date(Date.UTC(2024, 2, 1, 9, 5, 7)) },
      {
        subject: 'Zweite Nachricht — mit Anhang',
        from: person('Björn', 'bjoern@example.com'),
        text: 'Grüße\nFrom the second message\n',
        html: '<p>Grüße</p>',
        attachments: [{ fileName: 'data.bin', data: utf8('From inside an attachment\n') }],
        date: new Date(Date.UTC(2023, 11, 31, 23, 59, 59)),
      },
      { subject: 'Third', from: person('', 'carl@example.com'), text: 'three', date: new Date(Date.UTC(2024, 9, 12, 0, 0, 0)) },
    ]);

    const found = await readMbox(mbox);
    expect(found.map((message) => message.from)).toEqual([
      'ann@example.com Fri Mar  1 09:05:07 2024',
      'bjoern@example.com Sun Dec 31 23:59:59 2023',
      'carl@example.com Sat Oct 12 00:00:00 2024',
    ]);
    expect(found.map((message) => message.parsed.subject)).toEqual(['First', 'Zweite Nachricht — mit Anhang', 'Third']);
    expect(leaves(found[1].parsed.tree).map((part) => part.text ?? part.base64)).toEqual([
      'Grüße\r\nFrom the second message\r\n',
      '<p>Grüße</p>',
      Buffer.from('From inside an attachment\n').toString('base64'),
    ]);

    // Each message is the same file messageToEml gives, between a "From " line and a blank line.
    const emls = await Promise.all(mailbox.ids.map(async (id) => textOf(await messageToEml(mailbox, id))));
    expect(raw).toBe(
      `From ann@example.com Fri Mar  1 09:05:07 2024\n${emls[0]}\n` +
        `From bjoern@example.com Sun Dec 31 23:59:59 2023\n${emls[1]}\n` +
        `From carl@example.com Sat Oct 12 00:00:00 2024\n${emls[2]}\n\n`,
    );
    expect(mbox.type).toBe('application/mbox');
  });

  it('never needs to quote a message it built, whatever the text says', async () => {
    const { mbox, raw } = await mboxOf([{ text: 'From me\n>From you\nFrom: not a header\n' }]);
    expect(raw.match(/^>*From /gm)).toEqual(['From ']);
    const [found] = await readMbox(mbox);
    expect(found.parsed.tree.text).toBe('From me\r\n>From you\r\nFrom: not a header\r\n');
  });

  it('quotes "From " lines of an original source the mboxrd way, and changes nothing else', async () => {
    const source =
      'Subject: quoting\n\nFrom the start of a line\n>From one level down\n>>>From three levels down\n' +
      'Fromage is no problem\n From after a space neither\nFrom\n>From\nlast line: From here\n';
    const { mbox, raw } = await mboxOf([{ source: utf8(source), from: person('', 'unix@example.com') }], 'mbox');

    expect(raw).toBe(
      'From unix@example.com Thu Mar 21 14:05:09 2024\n' +
        'Subject: quoting\n\n>From the start of a line\n>>From one level down\n>>>>From three levels down\n' +
        'Fromage is no problem\n From after a space neither\nFrom\n>From\nlast line: From here\n\n',
    );
    const [found] = await readMbox(mbox);
    expect(unquoted(latin1(found.rawBase64))).toBe(source);
  });

  it('keeps the line ends inside each source and ends its own lines with LF', async () => {
    const unix = 'Subject: unix\n\nbody\n';
    const windows = 'Subject: windows\r\n\r\nbody\r\nFrom here\r\n';
    const { mbox, raw } = await mboxOf([{ source: utf8(unix) }, { source: utf8(windows) }], 'mbox');
    expect(raw).toBe(
      `From sender@example.com Thu Mar 21 14:05:09 2024\n${unix}\n` +
        `From sender@example.com Thu Mar 21 14:05:09 2024\nSubject: windows\r\n\r\nbody\r\n>From here\r\n\n`,
    );
    const found = await readMbox(mbox);
    expect(found.map((message) => message.parsed.subject)).toEqual(['unix', 'windows']);
    expect(unquoted(latin1(found[1].rawBase64))).toBe(windows);
  });

  it('ends a source that has no final line break before the next message starts', async () => {
    const { mbox, raw } = await mboxOf([{ source: utf8('Subject: a\n\nno line break at the end') }, { source: utf8('Subject: b\n\nb\n') }], 'mbox');
    expect(raw).toContain('no line break at the end\n\nFrom sender@example.com');
    expect((await readMbox(mbox)).map((message) => message.parsed.subject)).toEqual(['a', 'b']);
  });

  it('replaces an envelope line that a source already starts with', async () => {
    const { raw } = await mboxOf([{ source: utf8('From old@example.com Mon Jan  1 00:00:00 2001\nSubject: saved with its envelope\n\nbody\n') }], 'eml');
    expect(raw).toBe('From sender@example.com Thu Mar 21 14:05:09 2024\nSubject: saved with its envelope\n\nbody\n\n');
  });

  it('writes a placeholder sender and date where the message has none', async () => {
    const { raw } = await mboxOf([
      { from: null, date: null },
      { from: person('Spaces', 'not an address'), date: new Date(Number.NaN) },
    ]);
    expect(raw.match(/^From .*$/gm)).toEqual([
      'From MAILER-DAEMON Thu Jan  1 00:00:00 1970',
      'From MAILER-DAEMON Thu Jan  1 00:00:00 1970',
    ]);
  });

  it('gives an empty file for no messages', async () => {
    const { mbox } = await mboxOf([]);
    expect(mbox.size).toBe(0);
  });

  it('finds "From " lines wherever they fall in a large source, reading it a megabyte at a time', async () => {
    const megabyte = 1024 * 1024;
    const filler = `${'x'.repeat(62)}\n`;
    // Lines placed so that the megabyte boundary falls before, inside and after "From ", and inside a run of ">".
    const pieces: string[] = ['Subject: large\n\n'];
    let length = pieces[0].length;
    const padTo = (offset: number): void => {
      while (length + filler.length <= offset) {
        pieces.push(filler);
        length += filler.length;
      }
      const rest = offset - length;
      if (rest > 0) {
        pieces.push(`${'y'.repeat(rest - 1)}\n`);
        length += rest;
      }
    };
    const add = (line: string): void => {
      pieces.push(line);
      length += line.length;
    };
    padTo(megabyte);
    add('From exactly at the boundary\n');
    padTo(2 * megabyte - 2);
    add('From split after two letters\n');
    padTo(3 * megabyte - 3);
    add('>>>>>>From split inside the quote marks\n');
    padTo(4 * megabyte - 5);
    add('From \n');
    add('From right after the boundary\n');
    padTo(4 * megabyte + 500);
    add('From the end');
    const source = pieces.join('');

    const reads: number[] = [];
    const blob = tracked(new Blob([source]), reads);
    const mailbox = new FakeMailbox([{ name: 'Inbox', messages: [{ source: blob }] }], 'mbox');
    const mbox = await messagesToMbox(mailbox, mailbox.ids);
    const raw = decoder.decode(await mbox.arrayBuffer());

    expect(Math.max(...reads)).toBeLessThanOrEqual(megabyte);
    expect(raw.match(/^>*From .*$/gm)).toEqual([
      'From sender@example.com Thu Mar 21 14:05:09 2024',
      '>From exactly at the boundary',
      '>From split after two letters',
      '>>>>>>>From split inside the quote marks',
      '>From ',
      '>From right after the boundary',
      '>From the end',
    ]);
    const body = raw.slice(raw.indexOf('\n') + 1, -2);
    expect(unquoted(body) === source).toBe(true);
    expect(new Uint8Array(await bytesOf(mbox)).length).toBe(source.length + 6 + 'From sender@example.com Thu Mar 21 14:05:09 2024\n'.length + 2);
  });
});
