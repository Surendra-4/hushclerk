import { describe, expect, it } from 'vitest';
import type { MailMessage, Mailbox } from '../../src/model';
import { MsgError, openMsgFiles } from '../../src/msg';
import { bytesOf, fixture, fixtureBytes, fixtureJson, sha256, tracked } from '../mime/support/files';
import { expectToMatchExtractMsg, type OracleLimits, type OracleMsg } from './support/oracle';

/*
 * The fixtures were written by scripts/mime-msg-fixtures.py with another implementation's
 * compound file writer; oracle.json is what the Python package extract-msg reads from them.
 */
const oracle = fixtureJson<Record<string, OracleMsg>>('msg/oracle.json');

async function fixtureFile(name: string): Promise<{ name: string; blob: Blob }> {
  return { name, blob: await fixture(`msg/${name}`) };
}

/** A mailbox of one file, and the message in it. */
interface Opened {
  mailbox: Mailbox;
  message: MailMessage;
}

async function open(name: string): Promise<Opened> {
  const mailbox = await openMsgFiles([await fixtureFile(name)]);
  return { mailbox, message: await mailbox.message('0') };
}

/** Opens an attached message the way the site would: as the .msg file the reader hands over. */
async function openAttached({ mailbox, message }: Opened, index: number): Promise<Opened> {
  const attachment = message.attachments[index];
  const blob = await mailbox.attachment(message.id, attachment.id);
  const attached = await openMsgFiles([{ name: attachment.fileName, blob }]);
  return { mailbox: attached, message: await attached.message('0') };
}

async function rejection(work: Promise<unknown>): Promise<MsgError> {
  const error = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(MsgError);
  return error as MsgError;
}

/** Where extract-msg's reading is not the expected one; the tests further down state those values by hand. */
const LIMITS: Record<string, OracleLimits> = {
  'legacy-cyrillic.msg': { legacyText: true },
  'sent-on-behalf.msg': { sentOnBehalf: true },
};

describe('Outlook messages, against what extract-msg reads from the same files', () => {
  it.each(Object.keys(oracle))('%s', async (name) => {
    const mailbox = await openMsgFiles([await fixtureFile(name)]);
    await expectToMatchExtractMsg(mailbox, '0', oracle[name], LIMITS[name]);
  });

  it.each(Object.keys(oracle))('%s: the list row agrees with the message', async (name) => {
    const mailbox = await openMsgFiles([await fixtureFile(name)]);
    const [row] = await mailbox.list('messages', 0, 1);
    const message = await mailbox.message('0');

    expect(row).toEqual({
      id: '0',
      folderId: 'messages',
      subject: message.subject,
      from: message.from,
      to: message.to,
      date: message.date,
      attachmentCount: message.attachments.length,
    });
  });
});

describe('a message received through Exchange', () => {
  it('has Internet addresses for a sender and recipients that the file knows by their Exchange names', async () => {
    const { message } = await open('exchange-received.msg');

    expect(message.from).toEqual({ name: 'Asha Verma', address: 'asha.verma@example.org' });
    expect(message.to).toEqual([
      { name: 'Ravi Kumar', address: 'ravi@example.com' },
      // In the file only as an X.500 name; the address is the one the transport headers give that name.
      { name: 'Meera Nair', address: 'meera.nair@example.com' },
    ]);
    expect(message.cc).toEqual([{ name: 'Team', address: 'team@example.com' }]);
    expect(message.bcc).toEqual([{ name: '', address: 'audit@example.com' }]);
    expect(message.replyTo).toEqual([{ name: 'Finance Desk', address: 'finance@example.org' }]);
  });

  it('dates the message by when it was sent, and threads it by its headers', async () => {
    const { message } = await open('exchange-received.msg');

    expect(message.date?.toISOString()).toBe('2024-03-05T10:20:30.000Z');
    expect(message.messageId).toBe('<budget-1@example.org>');
    expect(message.inReplyTo).toBe('<budget-0@example.com>');
    expect(message.references).toEqual(['<budget-root@example.com>', '<budget-0@example.com>']);
  });

  it('recovers the HTML that Outlook kept only inside the compressed RTF body', async () => {
    const { message } = await open('exchange-received.msg');

    expect(message.text).toBe('Dear Ravi,\n\nthe budget is attached.\n');
    expect(message.html).toBe(
      '<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">' +
        '<style>p { margin: 0 }\r\n.q { color: #555 }</style></head><body lang="EN-GB">' +
        '<p>Dear Ravi, café – costs 5&nbsp;€ &amp; {braces} \\ backslash <b>bold</b><br>' +
        '<a href="https://example.org/a?b=1&amp;c=2">a link</a>' +
        '<img src="cid:logo@fixture.example" width="1" height="1"></p>' +
        '<p>日本語 and 😀 done</p></body></html>',
    );
  });

  it('tells the image the HTML shows from the file that is attached', async () => {
    const { mailbox, message } = await open('exchange-received.msg');

    expect(message.attachments).toEqual([
      {
        id: '0',
        fileName: 'Budget 2024.pdf',
        contentType: 'application/pdf',
        size: 77,
        inline: false,
        contentId: null,
      },
      {
        id: '1',
        fileName: 'logo.png',
        contentType: 'image/png',
        size: 70,
        inline: true,
        contentId: 'logo@fixture.example',
      },
    ]);
    const pdf = await mailbox.attachment('0', '0');
    expect(pdf.type).toBe('application/pdf');
    expect(new TextDecoder().decode(await pdf.arrayBuffer())).toMatch(/^%PDF-1\.4\n/);
  });

  it('has no RFC 822 source', async () => {
    const { mailbox } = await open('exchange-received.msg');
    expect(await mailbox.source('0')).toBeNull();
  });
});

describe('other ways Outlook stores a message', () => {
  it('reads HTML stored as bytes in the Internet code page, and a sender with a plain address', async () => {
    const { message } = await open('sent-html.msg');

    expect(message.subject).toBe('Grüße aus Köln — 日本語');
    expect(message.from).toEqual({ name: 'Zoë Müller', address: 'zoe@example.org' });
    expect(message.to).toEqual([{ name: 'Jürgen Groß', address: 'juergen@example.com' }]);
    expect(message.cc).toEqual([{ name: '', address: 'juergen.zwei@example.com' }]);
    expect(message.html).toBe('<html><body><p>Hallo Jürgen,</p><p>Grüße — 日本語.</p></body></html>');
    expect(message.text).toBe('Hallo Jürgen,\n\nGrüße — 日本語.\n');
    expect(message.references).toEqual(['<root-1@example.com>', '<orig-1@example.com>']);
  });

  it('gives an attachment the type its name implies, and a name when it has none', async () => {
    const { message } = await open('sent-html.msg');

    expect(message.attachments.map(({ fileName, contentType }) => [fileName, contentType])).toEqual([
      ['notes.txt', 'text/plain'],
      ['attachment-2.png', 'image/png'],
    ]);
  });

  it('reads text older than Unicode in the code page of the language it was written in', async () => {
    const { mailbox, message } = await open('legacy-cyrillic.msg');

    // The subject also carries Outlook 2002's marker for its "RE: " prefix, which is not text.
    expect(message.subject).toBe('RE: Счёт за март');
    expect(message.from).toEqual({ name: 'Иван Петров', address: 'ivan@example.ru' });
    expect(message.to).toEqual([{ name: 'Анна Смирнова', address: 'anna@example.ru' }]);
    expect(message.text).toBe('Здравствуйте!\nСчёт во вложении.\n');
    expect(message.html).toBe('<html><body><p>Здравствуйте!</p></body></html>');
    expect(message.attachments[0].fileName).toBe('счёт.txt');
    expect((await mailbox.list('messages', 0, 1))[0].subject).toBe('RE: Счёт за март');
  });

  it('does not give an author the address of the delegate who sent for them', async () => {
    const { message } = await open('sent-on-behalf.msg');
    expect(message.from).toEqual({ name: 'Devika Rao', address: '' });
  });

  it('finds the address of an author whom the file also names as the sender, in another form', async () => {
    const { message } = await open('one-person-two-forms.msg');
    expect(message.from).toEqual({ name: 'Asha Verma', address: 'asha.verma@example.org' });
  });

  it('has no HTML for a rich-text message, and names without addresses when that is all the file has', async () => {
    const { message } = await open('rich-text-draft.msg');

    expect(message.html).toBeNull();
    expect(message.text).toBe('Plain rich text\n');
    expect(message.from).toBeNull();
    expect(message.to).toEqual([
      { name: 'Ravi Kumar', address: '' },
      { name: '', address: 'meera.nair@example.com' },
    ]);
    expect(message.cc).toEqual([{ name: 'Team', address: '' }]);
    expect(message.date).toBeNull();
    expect(message.messageId).toBeNull();
  });

  it('shows the content of a clear-signed message instead of the envelope around it', async () => {
    const { mailbox, message } = await open('clear-signed.msg');

    expect(message.subject).toBe('Signed contract');
    expect(message.text).toBe('The signed text.');
    expect(message.attachments.map(({ fileName, contentType, size }) => [fileName, contentType, size])).toEqual([
      ['signed.pdf', 'application/pdf', 77],
      ['smime.p7s', 'application/x-pkcs7-signature', 51],
    ]);
    expect((await mailbox.attachment('0', message.attachments[0].id)).size).toBe(77);
  });
});

describe('a message attached to a message', () => {
  it('comes out as a .msg file named after its subject, which opens like any other', async () => {
    const outer = await open('attached-messages.msg');

    expect(outer.message.subject).toBe('FW: Site visit');
    // The sender is an Exchange name in the file. The address is in the transport headers, which
    // sit under the title line Outlook 2003 put above them.
    expect(outer.message.from).toEqual({ name: 'Asha Verma', address: 'asha.verma@example.org' });
    expect(outer.message.date?.toISOString()).toBe('2024-03-04T08:00:02.000Z');
    expect(outer.message.attachments).toEqual([
      {
        id: '0',
        fileName: 'Site visit.msg',
        contentType: 'application/vnd.ms-outlook',
        size: null,
        inline: false,
        contentId: null,
      },
      { id: '1', fileName: 'outer.txt', contentType: 'text/plain', size: 5, inline: false, contentId: null },
    ]);

    const original = await openAttached(outer, 0);
    expect(original.message).toMatchObject({
      subject: 'Site visit',
      from: { name: 'Ravi Kumar', address: 'ravi@example.com' },
      to: [{ name: 'Asha Verma', address: 'asha.verma@example.org' }],
      cc: [{ name: 'Meera Nair', address: 'meera.nair@example.com' }],
      text: 'The plan is attached.\n',
      html: '<html><body><p>The plan is attached.</p></body></html>',
    });
    expect(original.message.date?.toISOString()).toBe('2024-03-02T12:00:00.000Z');
    expect(original.message.attachments.map(({ fileName }) => fileName)).toEqual(['plan.pdf', 'Directions.msg']);
    expect(sha256(await bytesOf(await original.mailbox.attachment('0', '0')))).toBe(
      oracle['attached-messages.msg'].attachments[0].message?.attachments[0].sha256,
    );
  });

  it('can itself hold an attached message', async () => {
    const original = await openAttached(await open('attached-messages.msg'), 0);
    const innermost = await openAttached(original, 1);

    expect(innermost.message).toMatchObject({
      subject: 'Directions',
      from: { name: 'Meera Nair', address: 'meera.nair@example.com' },
      text: 'Take the second exit.\n',
      attachments: [],
    });
  });

  it('is written out the same every time', async () => {
    const { mailbox } = await open('attached-messages.msg');
    const first = await bytesOf(await mailbox.attachment('0', '0'));
    const second = await bytesOf(await (await open('attached-messages.msg')).mailbox.attachment('0', '0'));

    expect(sha256(first)).toBe(sha256(second));
    expect(first.length % 512).toBe(0);
  });
});

describe('openMsgFiles', () => {
  it('opens each file as one message of a single folder, in the order given', async () => {
    const names = ['sent-html.msg', 'exchange-received.msg', 'rich-text-draft.msg'];
    const mailbox = await openMsgFiles(await Promise.all(names.map(fixtureFile)));

    expect(mailbox.format).toBe('msg');
    expect(mailbox.folders).toEqual([{ id: 'messages', name: 'Messages', parentId: null, messageCount: 3 }]);
    expect(mailbox.messageCount).toBe(3);
    expect((await mailbox.list('messages', 0, 10)).map((row) => [row.id, row.subject, row.attachmentCount])).toEqual([
      ['0', 'Grüße aus Köln — 日本語', 2],
      ['1', 'Budget review', 2],
      ['2', 'Draft in rich text', 0],
    ]);
    expect((await mailbox.list('messages', 1, 1)).map((row) => row.id)).toEqual(['1']);
    expect(await mailbox.list('messages', 3, 10)).toEqual([]);
  });

  it('reads only the signature of each file until a message is asked for', async () => {
    const reads: number[] = [];
    await openMsgFiles([{ name: 'a.msg', blob: tracked(await fixture('msg/exchange-received.msg'), reads) }]);
    expect(reads).toEqual([8]);
  });

  it('rejects when no files are given', async () => {
    expect(await rejection(openMsgFiles([]))).toMatchObject({ name: 'MsgError', code: 'empty', fileName: null });
  });

  it('rejects an empty file, naming it', async () => {
    const files = [await fixtureFile('sent-html.msg'), { name: 'nothing.msg', blob: new Blob([]) }];
    expect(await rejection(openMsgFiles(files))).toMatchObject({ code: 'empty', fileName: 'nothing.msg' });
  });

  it('rejects a file that is not a compound file, naming it', async () => {
    const mail = { name: 'mail.eml', blob: await fixture('eml/plain-ascii.eml') };
    const error = await rejection(openMsgFiles([await fixtureFile('sent-html.msg'), mail]));
    expect(error).toMatchObject({ code: 'not-msg', fileName: 'mail.eml' });
  });

  it('lists a compound file that is no message under its file name, and rejects when it is opened', async () => {
    const mailbox = await openMsgFiles([await fixtureFile('word-document.doc'), await fixtureFile('sent-html.msg')]);

    const rows = await mailbox.list('messages', 0, 10);
    expect(rows.map((row) => row.subject)).toEqual(['word-document.doc', 'Grüße aus Köln — 日本語']);
    expect(await rejection(mailbox.message('0'))).toMatchObject({ code: 'not-msg', fileName: 'word-document.doc' });
  });

  it('reports a file that was cut short as damaged, wherever the cut is', async () => {
    const whole = fixtureBytes('msg/exchange-received.msg');
    for (const length of [100, 512, 1024, 3000, 8192, whole.length - 600]) {
      const mailbox = await openMsgFiles([{ name: 'cut.msg', blob: new Blob([whole.subarray(0, length)]) }]);

      expect((await mailbox.list('messages', 0, 1))[0].subject, `cut at ${length}`).toBe('cut.msg');
      const error = await rejection(mailbox.message('0'));
      expect(error, `cut at ${length}`).toMatchObject({ code: 'damaged', fileName: 'cut.msg' });
    }
  });

  it('never fails in any other way on a file whose bytes were overwritten', async () => {
    const whole = fixtureBytes('msg/attached-messages.msg');
    let state = 12345;
    const random = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state;
    };
    for (let round = 0; round < 300; round++) {
      const bytes = whole.slice();
      for (let hit = 0; hit < 1 + (round % 8); hit++) {
        const at = 8 + (random() % (bytes.length - 8));
        bytes.fill(random() & 0xff, at, at + 1 + (random() % 16));
      }
      const mailbox = await openMsgFiles([{ name: 'noise.msg', blob: new Blob([bytes]) }]);
      await mailbox.list('messages', 0, 1);
      const outcome = await mailbox
        .message('0')
        .then(async (message) => {
          for (const attachment of message.attachments) await mailbox.attachment('0', attachment.id).catch(asMsgError);
          return null;
        })
        .catch(asMsgError);
      expect(outcome === null || ['damaged', 'not-msg'].includes(outcome.code), `round ${round}`).toBe(true);
    }
  });

  it('rejects ids that nothing answers to', async () => {
    const mailbox = await openMsgFiles([await fixtureFile('exchange-received.msg')]);

    expect(await rejection(mailbox.list('inbox', 0, 10))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.message('1'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.attachment('0', '2'))).toMatchObject({ code: 'not-found' });
  });
});

function asMsgError(reason: unknown): MsgError {
  expect(reason).toBeInstanceOf(MsgError);
  return reason as MsgError;
}
