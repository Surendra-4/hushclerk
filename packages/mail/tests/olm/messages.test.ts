import { describe, expect, it } from 'vitest';
import type { MailMessage, Mailbox } from '../../src/model';
import { OlmError, openOlm } from '../../src/olm/index';
import { folderAt, listAll, onlyMessageId, utf8 } from './support/helpers';
import { buildOlm, messageXml } from './support/synthetic-olm';
import type { SyntheticMessage } from './support/synthetic-olm';

function inboxOf(messages: (SyntheticMessage | Uint8Array)[]): Promise<Mailbox> {
  return buildOlm([{ root: 'Local', folders: [{ path: 'Inbox', messages }] }]).then((archive) => openOlm(archive));
}

/** The message a mailbox makes of one synthetic message. */
async function read(message: SyntheticMessage | Uint8Array): Promise<MailMessage> {
  const mailbox = await inboxOf([message]);
  return mailbox.message(await onlyMessageId(mailbox));
}

describe('a message', () => {
  it('comes with its subject, sender, recipients of each kind, ids and time', async () => {
    const message = await read({
      subject: 'Quarterly numbers & next steps',
      from: { name: 'Ada Lovelace', address: 'ada@example.com' },
      to: [
        { name: 'Grace Hopper', address: 'grace@example.com' },
        { name: 'Alan Turing', address: 'alan@example.com' },
      ],
      cc: [{ name: 'Edsger Dijkstra', address: 'edsger@example.com' }],
      bcc: [{ name: 'Barbara Liskov', address: 'barbara@example.com' }],
      replyTo: [{ name: 'Ada (private)', address: 'ada@home.example' }],
      sent: '2024-03-09T17:55:40',
      received: '2024-03-09T17:55:44',
      messageId: 'CAF0001@mail.example.com',
      text: 'Numbers attached.',
      elements: {
        OPFMessageCopyInReplyTo: '<CAF0000@mail.example.com>',
        OPFMessageCopyReferences:
          '<CAE9998@mail.example.com> <CAE9999@mail.example.com>\r\n <CAF0000@mail.example.com>',
      },
    });
    expect(message).toEqual({
      // Positions: the message file among the archive's entries, the inbox among the folders.
      id: '17',
      folderId: '1',
      subject: 'Quarterly numbers & next steps',
      from: { name: 'Ada Lovelace', address: 'ada@example.com' },
      to: [
        { name: 'Grace Hopper', address: 'grace@example.com' },
        { name: 'Alan Turing', address: 'alan@example.com' },
      ],
      date: new Date('2024-03-09T17:55:40Z'),
      attachmentCount: 0,
      cc: [{ name: 'Edsger Dijkstra', address: 'edsger@example.com' }],
      bcc: [{ name: 'Barbara Liskov', address: 'barbara@example.com' }],
      replyTo: [{ name: 'Ada (private)', address: 'ada@home.example' }],
      messageId: '<CAF0001@mail.example.com>',
      inReplyTo: '<CAF0000@mail.example.com>',
      references: ['<CAE9998@mail.example.com>', '<CAE9999@mail.example.com>', '<CAF0000@mail.example.com>'],
      text: 'Numbers attached.',
      html: null,
      attachments: [],
    });
  });

  it('reads its stored times as UTC, whatever zone the reader is in', async () => {
    const zone = process.env.TZ;
    process.env.TZ = 'Asia/Kolkata';
    try {
      const { date } = await read({ sent: '2024-01-01T00:30:00' });
      expect(date?.toISOString()).toBe('2024-01-01T00:30:00.000Z');
      expect(date?.getHours()).toBe(6);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('is dated by when it was received when it was never sent, and not at all without a real time', async () => {
    expect((await read({ received: '2018-06-20T18:49:36' })).date).toEqual(new Date('2018-06-20T18:49:36Z'));
    expect((await read({})).date).toBeNull();
    expect((await read({ sent: '2024-02-30T10:00:00' })).date).toBeNull();
    expect((await read({ sent: 'yesterday', received: '2024-03-01T25:00:00' })).date).toBeNull();
  });

  it('names its author, or whoever sent it when no author is recorded', async () => {
    const author = { name: 'Ken Lay', address: 'ken@example.com' };
    const sender = { name: 'Announcements', address: 'announce@example.com' };
    expect((await read({ from: author, sender })).from).toEqual(author);
    expect((await read({ sender })).from).toEqual(sender);
    expect((await read({ subject: 'a draft' })).from).toBeNull();
  });

  it('tidies display names: a name that repeats the address is no name', async () => {
    const { to } = await read({
      to: [
        { name: 'jane.doe@acme.com', address: 'jane.doe@acme.com' },
        { name: "'John.Doe@Acme.com'", address: 'john.doe@acme.com' },
        { name: '"Bill Rapp" <Bill Rapp/HOU/EES@EES>', address: 'Bill Rapp/HOU/EES@EES' },
        { name: '"Sellers, Emily"', address: 'emily@example.com' },
        { address: 'only@example.com' },
        { name: 'No Address' },
        {},
      ],
    });
    expect(to).toEqual([
      { name: '', address: 'jane.doe@acme.com' },
      { name: '', address: 'john.doe@acme.com' },
      { name: 'Bill Rapp', address: 'Bill Rapp/HOU/EES@EES' },
      { name: 'Sellers, Emily', address: 'emily@example.com' },
      { name: '', address: 'only@example.com' },
      { name: 'No Address', address: '' },
    ]);
  });

  it('gives message ids in angle brackets, whether or not the archive wrote them so', async () => {
    const bracketed = await read({
      messageId: '<id-1@example.com>',
      elements: {
        OPFMessageCopyInReplyTo: 'id-0@example.com',
        OPFMessageCopyReferences: 'id-a@example.com id-0@example.com',
      },
    });
    expect(bracketed.messageId).toBe('<id-1@example.com>');
    expect(bracketed.inReplyTo).toBe('<id-0@example.com>');
    expect(bracketed.references).toEqual(['<id-a@example.com>', '<id-0@example.com>']);

    const unthreaded = await read({ elements: { OPFMessageCopyMessageID: null } });
    expect(unthreaded.messageId).toBeNull();
    expect(unthreaded.inReplyTo).toBeNull();
    expect(unthreaded.references).toEqual([]);
  });
});

describe('bodies', () => {
  const html = '<html><body><p>Caf&eacute; &amp; cr&egrave;me &lt;3</p>\n<p>second</p></body></html>';

  it('gives an HTML message its HTML exactly as stored, and no text', async () => {
    const message = await read({ html });
    expect(message.html).toBe(html);
    expect(message.text).toBeNull();
  });

  it('gives a plain-text message its text, line breaks as line feeds', async () => {
    const message = await read({ text: 'Dear Bill,\r\n\r\n  indented <not a tag> & such\r\nEmily\r\n' });
    expect(message.text).toBe('Dear Bill,\n\n  indented <not a tag> & such\nEmily\n');
    expect(message.html).toBeNull();
  });

  it('keeps HTML source that was mailed as plain text as text', async () => {
    const source = '<html>\n<head><title>Tip of the Day</title></head>\n<body><b>Save 15%</b></body></html>';
    const message = await read({ text: source });
    expect(message.text).toBe(source);
    expect(message.html).toBeNull();
  });

  it('takes the text element as the plain alternative when the two bodies differ', async () => {
    const message = await read({ html, elements: { OPFMessageCopyBody: 'Café & crème <3\nsecond' } });
    expect(message.html).toBe(html);
    expect(message.text).toBe('Café & crème <3\nsecond');
  });

  it('decides by the look of the body when the archive does not say whether it is HTML', async () => {
    const unflagged = { OPFMessageGetHasHTML: null, OPFMessageGetHasRichText: null };
    const asHtml = await read({ html, elements: unflagged });
    expect([asHtml.text, asHtml.html]).toEqual([null, html]);
    const asText = await read({ text: 'See <https://example.com/a> for more.', elements: unflagged });
    expect([asText.text, asText.html]).toEqual(['See <https://example.com/a> for more.', null]);
  });

  it('has neither when the message is empty', async () => {
    const message = await read({ subject: 'nothing inside' });
    expect([message.text, message.html]).toEqual([null, null]);
  });
});

describe('message files that are not clean XML', () => {
  const message: SyntheticMessage = {
    subject: 'Żółw – 亀',
    from: { name: 'Zoë', address: 'zoe@example.com' },
    sent: '2024-03-09T17:55:40',
    text: 'Zażółć gęślą jaźń',
  };
  const expected = {
    subject: 'Żółw – 亀',
    from: { name: 'Zoë', address: 'zoe@example.com' },
    text: 'Zażółć gęślą jaźń',
  };

  it('reads a file that starts with a byte-order mark', async () => {
    const xml = utf8(messageXml(message));
    expect(await read(new Uint8Array([0xef, 0xbb, 0xbf, ...xml]))).toMatchObject(expected);
  });

  it('reads a file with an XML declaration, in UTF-16', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-16"?>\n${messageXml(message)}`;
    const bytes = new Uint8Array(2 + xml.length * 2);
    bytes.set([0xff, 0xfe]);
    for (let at = 0; at < xml.length; at++) {
      bytes[2 + at * 2] = xml.charCodeAt(at) & 0xff;
      bytes[3 + at * 2] = xml.charCodeAt(at) >> 8;
    }
    expect(await read(bytes)).toMatchObject(expected);
  });

  it('reads a file holding control characters that XML does not allow', async () => {
    const xml = messageXml({
      subject: 'Re: budgetSUBJECT',
      from: { name: 'ZoëNAME', address: 'zoe@example.com' },
      text: 'line oneBODYline two',
    })
      .replace('SUBJECT', '\u0001\u000b final')
      .replace('NAME', '&#31;')
      .replace('BODY', '\u000b\u0000');
    const got = await read(utf8(xml));
    // A header is one line, so control characters in it become a space; a body is left as stored.
    expect(got.subject).toBe('Re: budget final');
    expect(got.from).toEqual({ name: 'Zoë', address: 'zoe@example.com' });
    expect(got.text).toBe('line one\u000b\u0000line two');
  });

  it('reads a file holding bytes that are not valid UTF-8', async () => {
    const xml = utf8(messageXml({ subject: 'Party at 8 ???', text: 'See you there' }));
    // Half of an emoji, as a cut-off line leaves it: a lone surrogate in UTF-8 clothing.
    xml.set([0xed, 0xa0, 0xbd], xml.indexOf(0x3f));
    const got = await read(xml);
    expect(got.subject).toMatch(/^Party at 8 \ufffd+$/);
    expect(got.text).toBe('See you there');
  });

  it('unfolds a subject that was stored with its line breaks', async () => {
    expect((await read({ subject: 'A subject folded\r\n\tover two lines ' })).subject).toBe(
      'A subject folded over two lines',
    );
  });

  it('lists a message by its header fields without parsing its bodies', async () => {
    // A body no XML parser accepts: listing cuts the bodies out before parsing, opening cannot.
    const xml = messageXml({
      subject: 'Body is broken',
      from: { address: 'ada@example.com' },
      text: 'BODY',
    }).replaceAll('BODY', 'a raw <b>tag</i> & an <unclosed one');
    const mailbox = await inboxOf([utf8(xml)]);
    const [summary] = await listAll(mailbox, 'Inbox');
    expect(summary).toMatchObject({ subject: 'Body is broken', from: { name: '', address: 'ada@example.com' } });
    const failure = await mailbox.message(summary.id).catch((error: unknown) => error);
    expect(failure).toMatchObject({ name: 'OlmError', code: 'damaged' });
  });

  it('lists a message it cannot parse as a blank row, and says why when it is opened', async () => {
    const broken = utf8('<emails><email><OPFMessageCopySubject>cut off in the mid');
    const notMail = utf8('<contacts elementCount="0"></contacts>');
    const mailbox = await inboxOf([{ subject: 'before' }, broken, notMail, { subject: 'after' }]);
    const summaries = await listAll(mailbox, 'Inbox');
    expect(summaries.map(({ subject }) => subject)).toEqual(['before', '', '', 'after']);
    const blank = { subject: '', from: null, to: [], date: null, attachmentCount: 0 };
    expect(summaries[1]).toEqual({ id: summaries[1].id, folderId: folderAt(mailbox, 'Inbox').id, ...blank });
    for (const { id } of summaries.slice(1, 3)) {
      const failure = await mailbox.message(id).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(OlmError);
      expect(failure).toMatchObject({ name: 'OlmError', code: 'damaged' });
    }
  });
});

describe('listing a folder', () => {
  it('returns the window asked for, in stored order, and nothing past the end', async () => {
    const mailbox = await inboxOf(Array.from({ length: 40 }, (_, index) => ({ subject: `message ${index}` })));
    const { id } = folderAt(mailbox, 'Inbox');
    const subjectsOf = async (offset: number, limit: number) =>
      (await mailbox.list(id, offset, limit)).map(({ subject }) => subject);
    expect(await subjectsOf(0, 3)).toEqual(['message 0', 'message 1', 'message 2']);
    expect(await subjectsOf(17, 21)).toEqual(Array.from({ length: 21 }, (_, index) => `message ${index + 17}`));
    expect(await subjectsOf(38, 10)).toEqual(['message 38', 'message 39']);
    expect(await subjectsOf(40, 10)).toEqual([]);
    expect(await subjectsOf(5, 0)).toEqual([]);
  });

  it('summarizes a message the same way opening it does', async () => {
    const mailbox = await inboxOf([
      {
        subject: 'With files',
        from: { name: 'Ada', address: 'ada@example.com' },
        to: [{ name: 'Grace', address: 'grace@example.com' }],
        sent: '2024-03-09T17:55:40',
        html: '<p><img src="cid:logo@example"></p>',
        attachments: [
          { name: 'logo.png', contentType: 'image/png', contentId: 'logo@example', data: utf8('png') },
          { name: 'report.pdf', contentType: 'application/pdf', data: utf8('pdf') },
        ],
      },
    ]);
    const [summary] = await listAll(mailbox, 'Inbox');
    const { id, folderId, subject, from, to, date, attachmentCount } = await mailbox.message(summary.id);
    expect(summary).toEqual({ id, folderId, subject, from, to, date, attachmentCount });
    expect(summary).toMatchObject({
      subject: 'With files',
      attachmentCount: 2,
      date: new Date('2024-03-09T17:55:40Z'),
    });
  });

  it('rejects ids it did not hand out', async () => {
    const mailbox = await inboxOf([{ subject: 'one' }]);
    const message = await onlyMessageId(mailbox);
    const failures = await Promise.all(
      [
        mailbox.list('2', 0, 10),
        mailbox.list('Inbox', 0, 10),
        // An entry of the archive that is not a message: its contacts file.
        mailbox.message('2'),
        mailbox.message('4000'),
        mailbox.message('-1'),
        mailbox.attachment(message, '0'),
        mailbox.attachment(message, 'first'),
        mailbox.attachment('4000', '0'),
      ].map((call) => call.catch((error: unknown) => error)),
    );
    for (const failure of failures) expect(failure).toMatchObject({ name: 'OlmError', code: 'not-found' });
  });
});
