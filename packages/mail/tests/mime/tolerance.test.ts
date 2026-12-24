import { describe, expect, it } from 'vitest';
import { openEmlFiles } from '../../src/eml';
import type { MailMessage, Mailbox } from '../../src/model';
import { bytesOf, fixture, fixtureBytes, indexOfBytes } from './support/files';

/*
 * What a mail client is expected to make of mail that Python's parser reads differently, or
 * does not read at all. Each case here is a field the oracle test leaves out, by name, in
 * scripts/mime-fixtures.py.
 */

async function open(name: string): Promise<{ mailbox: Mailbox; message: MailMessage }> {
  const mailbox = await openEmlFiles([{ name: `${name}.eml`, blob: await fixture(`eml/${name}.eml`) }]);
  return { mailbox, message: await mailbox.message('0') };
}

async function attachmentText(mailbox: Mailbox, message: MailMessage, index: number): Promise<string> {
  const content = await mailbox.attachment(message.id, message.attachments[index].id);
  return new TextDecoder().decode(await content.arrayBuffer());
}

describe('dates', () => {
  it('falls back to the newest Received header when there is no Date header', async () => {
    const { message } = await open('no-date');
    expect(message.date?.toISOString()).toBe('2024-03-19T01:04:05.000Z');
  });

  it('has no date for a message that gives none it can read', async () => {
    const { message } = await open('bad-date');
    expect(message.date).toBeNull();
  });
});

describe('headers', () => {
  it('reads raw Latin-1 bytes in headers instead of replacing them', async () => {
    const { message } = await open('raw-latin1-headers');
    expect(message.subject).toBe('Grüße aus Köln');
    expect(message.from).toEqual({ name: 'Jörg Müller', address: 'joerg@example.org' });
  });

  it('reads raw UTF-8 in headers', async () => {
    const { message } = await open('raw-utf8-headers');
    expect(message.subject).toBe('Отчёт за март ✔');
    expect(message.from).toEqual({ name: 'Иван Петров', address: 'ivan@example.com' });
  });

  it('takes a comment after a bare address as the name', async () => {
    const { message } = await open('comment-as-name');
    expect(message.from).toEqual({ name: 'Old Style Mailer', address: 'old-style@example.org' });
    expect(message.to).toEqual([{ name: 'Comment Name', address: 'comment@example.com' }]);
  });
});

describe('bodies', () => {
  it('reads a body labelled US-ASCII that holds Windows-1252 punctuation', async () => {
    const { message } = await open('wrong-charset-label');
    expect(message.text).toBe('“Quoted” – costs €10.\n');
  });

  it('reads a body in a charset nobody knows as UTF-8 when it is UTF-8', async () => {
    const { message } = await open('unknown-charset-label');
    expect(message.text).toBe('Actually UTF-8: naïve café ☕\n');
  });

  it('shows the body of a multipart that names no boundary as text', async () => {
    const { message } = await open('no-boundary-parameter');
    expect(message.text).toBe('This body was meant to have parts.\n');
    expect(message.attachments).toEqual([]);
  });

  it('drops the blanks a relay added to quoted-printable lines and keeps the encoded ones', async () => {
    const { message } = await open('quoted-printable-padding');
    expect(message.text).toBe('Padded line:\nKept blanks:  \nDone.\n');
  });

  it('joins flowed lines, quoted ones too, and leaves the signature separator alone', async () => {
    const { message } = await open('format-flowed');
    expect(message.text).toBe(
      'A paragraph that was wrapped by the sender with soft line breaks, which a reader joins again.\n' +
        '> a quoted line that flows on.\n' +
        'space-stuffed line\n' +
        '-- \n' +
        'signature\n',
    );
  });

  it('decodes HTML by the charset it names for itself when the part names none', async () => {
    const { message } = await open('html-meta-charset');
    expect(message.html).toContain('<p>Привет, мир</p>');
    expect(message.text).toBeNull();
  });

  it('keeps the HTML exactly as it was stored', async () => {
    const { message } = await open('alternative');
    expect(message.html).toBe(
      '<html><body><p>Bonjour,</p><p>La réunion est à <b>10&nbsp;h</b> — salle « Curie ».</p></body></html>\n',
    );
  });
});

describe('attachments', () => {
  it('finds an inline image whose link percent-encodes its content id', async () => {
    const { message } = await open('cid-percent-encoded');
    expect(message.attachments).toMatchObject([
      { fileName: 'image001.png', contentId: 'image001.png@01DA7F12.3456ABCD', inline: true },
    ]);
  });

  it('offers a picture that is only placed between paragraphs as a file', async () => {
    const { message } = await open('apple-mail-inline');
    expect(message.text).toBe('Before the picture.\nAfter the picture.');
    expect(message.attachments).toMatchObject([{ fileName: 'photo.png', inline: false, contentId: null }]);
  });

  it('names files whose parts name none, by position and type', async () => {
    const { message } = await open('nameless-parts');
    expect(message.attachments.map((attachment) => attachment.fileName)).toEqual([
      'attachment-1.png',
      'attachment-2.bin',
    ]);
  });

  it('hands over an attached message byte for byte, named after its subject', async () => {
    const { mailbox, message } = await open('nested-message');
    expect(message.attachments).toMatchObject([
      { fileName: 'Original delivery schedule.eml', contentType: 'message/rfc822', inline: false },
    ]);

    const attached = await bytesOf(await mailbox.attachment('0', message.attachments[0].id));
    const outer = fixtureBytes('eml/nested-message.eml');
    const start = indexOfBytes(outer, attached);
    expect(start).toBeGreaterThan(0);
    // Everything between the part's headers and the line break that belongs to the closing boundary.
    expect(new TextDecoder().decode(outer.subarray(start + attached.length))).toBe('\r\n--outer-boundary--\r\n');

    const inner = await openEmlFiles([{ name: 'attached.eml', blob: new Blob([attached]) }]);
    const innerMessage = await inner.message('0');
    expect(innerMessage.from).toEqual({ name: 'Original Sender', address: 'original@example.net' });
    expect(innerMessage.attachments.map((attachment) => attachment.fileName)).toEqual(['schedule.pdf']);
  });

  it('does not count the attachments of an attached message as its own', async () => {
    const { mailbox, message } = await open('nested-message');
    expect(message.attachments).toHaveLength(1);
    expect((await mailbox.list(mailbox.folders[0].id, 0, 1))[0].attachmentCount).toBe(1);
  });

  it('treats the parts of a digest as attached messages', async () => {
    const { message } = await open('digest');
    expect(message.attachments.map((attachment) => attachment.fileName)).toEqual([
      'First of the digest.eml',
      'Second of the digest.eml',
    ]);
  });

  it('hands over a calendar invitation as text', async () => {
    const { mailbox, message } = await open('calendar-invite');
    expect(message.attachments).toMatchObject([{ fileName: 'attachment-1.ics', contentType: 'text/calendar' }]);
    expect(await attachmentText(mailbox, message, 0)).toBe(
      'BEGIN:VCALENDAR\nVERSION:2.0\nMETHOD:REQUEST\nBEGIN:VEVENT\nSUMMARY:Budget review\nEND:VEVENT\nEND:VCALENDAR\n',
    );
  });

  it('keeps what arrived of an attachment that was cut off', async () => {
    const { mailbox, message } = await open('truncated-attachment');
    expect(message.text).toBe('Both files are attached.\n');
    expect(message.attachments).toMatchObject([{ fileName: 'invoice-2024-03.pdf', contentType: 'application/pdf' }]);

    const partial = await attachmentText(mailbox, message, 0);
    expect(partial.length).toBeGreaterThan(30);
    expect('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n').toContain(partial);
  });
});
